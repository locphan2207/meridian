import { describe, expect, it } from "vitest";

import {
  rebuildMember,
  unpackLedger,
  packLedger,
  unpackMember,
  packMember,
  withHoldings,
  emptyLedger,
  nextLedger,
} from "./congressArchive";
import {
  HOLDINGS_KEEP_DAYS,
  annualRank,
  holdingsCutoff,
  holdingsExpiry,
  nextAnnuals,
  packAnnualEntry,
  packAsset,
  planAnnuals,
  unpackAnnualEntry,
  unpackAsset,
  unpackHoldings,
  packHoldings,
  type AnnualEntry,
  type HoldingRow,
  type StoredHoldings,
} from "./congressHoldings";
import type { CongressMember } from "./congressMembers";

const TODAY = "2026-11-01";
const NOW = Date.parse("2026-11-01T13:20:00Z");

const ADAMS: CongressMember = {
  id: "A000370",
  name: "Alma S. Adams",
  party: "D",
  chamber: "house",
  state: "NC",
  district: 12,
  current: true,
};

const e = (
  docId: string,
  filed: string,
  filingType = "O",
  year = 2025,
  who = "A000370",
) => ({
  docId,
  filed,
  filingType,
  year,
  who,
});
const memberOf = (x: { who: string }) => (x.who === "none" ? undefined : x.who);

const holdings = (
  docId: string,
  filed: string,
  over: Partial<StoredHoldings> = {},
): StoredHoldings => ({
  id: `H-${docId}`,
  docId,
  year: 2025,
  filed,
  url: `https://disclosures-clerk.house.gov/public_disc/financial-pdfs/2025/${docId}.pdf`,
  kind: "annual",
  state: "read",
  expected: 1,
  read: 1,
  scheduleA: "table",
  assets: [
    {
      page: 1,
      asset: "Apple Inc. (AAPL) [ST]",
      assetType: "ST",
      ticker: "AAPL",
      symbol: "AAPL",
      value: "$1,001 - $15,000",
      valueBand: 2,
    },
  ],
  storedAt: NOW,
  ...over,
});

describe("annualRank", () => {
  it("a later reporting year, then a later filing, then a later DocID, ranks first", () => {
    expect(
      annualRank(
        e("10070000", "2025-05-15", "O", 2024),
        e("10060000", "2026-05-15"),
      ),
    ).toBeLessThan(0);
    expect(
      annualRank(e("10079783", "2026-06-06", "A"), e("10075432", "2026-04-19")),
    ).toBeGreaterThan(0);
    expect(
      annualRank(
        e("10081069", "2026-09-09", "A"),
        e("10079783", "2026-06-06", "A"),
      ),
    ).toBeGreaterThan(0);
    expect(
      annualRank(e("10070001", "2026-05-15"), e("9116162", "2026-05-15")),
    ).toBeGreaterThan(0);
    expect(
      annualRank(e("10070001", "2026-05-15"), e("10070001", "2026-05-15")),
    ).toBe(0);
  });
});

describe("planAnnuals", () => {
  it("each member's best report, oldest filing first; amendments only after an original of their year", () => {
    const plan = planAnnuals(
      [
        // Bacon's 2025: the original, then two amendments — the last filed wins.
        e("10075432", "2026-04-19", "O", 2025, "B001298"),
        e("10079783", "2026-06-06", "A", 2025, "B001298"),
        e("10081069", "2026-09-09", "A", 2025, "B001298"),
        // Adams: a candidate's amended report before any original, then the annual.
        e("10063536", "2025-03-13", "A", 2025),
        e("10077643", "2026-05-12"),
        // Someone no current member is.
        e("10070000", "2026-05-15", "O", 2025, "none"),
        // Not an annual at all.
        e("20016861", "2026-05-15", "P"),
      ],
      {},
      memberOf,
      TODAY,
      40,
    );
    expect(plan.todo.map((t) => [t.entry.docId, t.member, t.amends])).toEqual([
      ["10077643", "A000370", undefined],
      ["10081069", "B001298", "10075432"],
    ]);
    expect(plan).toMatchObject({ backlog: 0, members: 2, unmatched: 1 });
  });

  it("skips what is stored, passes over what is not an annual, and never reads below what is stored", () => {
    const entries = [
      e("10077643", "2026-05-12"),
      e("10069999", "2026-06-01", "A"),
      e("10070000", "2025-05-15", "O", 2024),
    ];
    const stored: Record<string, AnnualEntry> = {
      "10077643": {
        filed: "2026-05-12",
        member: "A000370",
        year: 2025,
        state: "stored",
      },
    };
    // The A ranks first and is unread.
    expect(
      planAnnuals(entries, stored, memberOf, TODAY, 40).todo.map(
        (t) => t.entry.docId,
      ),
    ).toEqual(["10069999"]);
    // Read once and found to be a candidate's: the stored original stands, and nothing is read.
    const other = {
      ...stored,
      "10069999": {
        filed: "2026-06-01",
        member: "A000370",
        year: 2025,
        state: "other" as const,
      },
    };
    expect(planAnnuals(entries, other, memberOf, TODAY, 40).todo).toEqual([]);
    // Nothing stored and the A passed over: the original, not the year before.
    const none: Record<string, AnnualEntry> = { "10069999": other["10069999"] };
    expect(
      planAnnuals(entries, none, memberOf, TODAY, 40).todo.map(
        (t) => t.entry.docId,
      ),
    ).toEqual(["10077643"]);
    // A report stored from an index this run did not read still counts.
    const elsewhere = {
      "10090000": {
        filed: "2026-07-01",
        member: "A000370",
        year: 2025,
        state: "stored" as const,
      },
    };
    expect(planAnnuals(entries, elsewhere, memberOf, TODAY, 40).todo).toEqual(
      [],
    );
  });

  it("a pending 404 is read again; the limit leaves a backlog; reports older than two years are not planned", () => {
    const pending = {
      "10077643": {
        filed: "2026-05-12",
        member: "A000370",
        year: 2025,
        state: "pending" as const,
        since: TODAY,
      },
    };
    expect(
      planAnnuals([e("10077643", "2026-05-12")], pending, memberOf, TODAY, 40)
        .todo,
    ).toHaveLength(1);

    const many = ["A000001", "A000002", "A000003"].map((m, i) =>
      e(`1007000${i}`, `2026-05-1${i}`, "O", 2025, m),
    );
    expect(planAnnuals(many, {}, memberOf, TODAY, 2)).toMatchObject({
      backlog: 1,
    });
    expect(planAnnuals(many, {}, memberOf, TODAY, 0)).toMatchObject({
      todo: [],
      backlog: 3,
    });

    expect(
      planAnnuals(
        [e("10050000", "2024-10-30", "O", 2023)],
        {},
        memberOf,
        TODAY,
        40,
      ).todo,
    ).toEqual([]);
  });
});

describe("the packed asset", () => {
  it("round-trips every field; the value is written only without a band", () => {
    const full: HoldingRow = {
      page: 3,
      asset: "Resolute Holdings Management - Common Stock (RHLD) [ST]",
      subholding: "Charles Schwab Brokerage Account 1",
      owner: "SP",
      assetType: "ST",
      ticker: "RHLD",
      symbol: "RHLD",
      valueBand: 5,
      value: "$100,001 - $250,000",
      incomeTypes: ["Capital Gains", "Interest"],
      income: "$1 - $200",
      description: "In a trust.",
      location: "Greenville, SC, US",
      comments: "As filed.",
      unread: ["owner"],
    };
    expect(packAsset(full).split("\t")[8]).toBe("");
    expect(unpackAsset(packAsset(full))).toEqual(full);
    const exact: HoldingRow = {
      page: 1,
      asset: "Amcor plc Ordinary Shares (AMCR) [ST]",
      value: "$1,251.00",
    };
    expect(unpackAsset(packAsset(exact))).toEqual(exact);
    // Absent stays absent — a blank owner is not "self", a blank value is not zero.
    expect(
      unpackAsset(packAsset({ page: 1, asset: "X [BA]", value: "" })),
    ).toEqual({
      page: 1,
      asset: "X [BA]",
      value: "",
    });
  });

  it("drops what it cannot read whole", () => {
    expect(unpackAsset("1\tX")).toBeNull();
    expect(
      unpackAsset(
        packAsset({ page: 1, asset: "X", value: "None", valueBand: 0 }).replace(
          "\t0\t",
          "\t13\t",
        ),
      ),
    ).toBeNull();
    expect(unpackAsset(42)).toBeNull();
  });

  it("holdings round-trip, and a document without its id, date or state is none", () => {
    const h = holdings("10077643", "2026-05-12", {
      kind: "amendment",
      amends: "10070000",
    });
    expect(unpackHoldings(JSON.parse(JSON.stringify(packHoldings(h))))).toEqual(
      h,
    );
    const paper = holdings("9116162", "2026-05-14", {
      state: "paper",
      assets: undefined,
      expected: undefined,
      read: undefined,
      scheduleA: undefined,
    });
    const {
      assets: _a,
      expected: _e,
      read: _r,
      scheduleA: _s,
      ...bare
    } = paper;
    expect(
      unpackHoldings(JSON.parse(JSON.stringify(packHoldings(paper)))),
    ).toEqual(bare);
    expect(
      unpackHoldings({
        docId: "1",
        year: 2025,
        filed: "May",
        state: "read",
        kind: "annual",
      }),
    ).toBeNull();
    expect(unpackHoldings(null)).toBeNull();
  });
});

describe("the ledger entries", () => {
  it("round-trip, pending with its first 404, and prune with the holdings", () => {
    const stored: AnnualEntry = {
      filed: "2026-05-12",
      member: "A000370",
      year: 2025,
      state: "stored",
    };
    const pending: AnnualEntry = {
      filed: "2026-05-12",
      member: "A000370",
      year: 2025,
      state: "pending",
      since: TODAY,
    };
    expect(unpackAnnualEntry(packAnnualEntry("10077643", stored))).toEqual([
      "10077643",
      stored,
    ]);
    expect(unpackAnnualEntry(packAnnualEntry("10077643", pending))).toEqual([
      "10077643",
      pending,
    ]);
    expect(
      unpackAnnualEntry("10077643 2026-05-12 A000370 2025 pending"),
    ).toBeNull();
    expect(
      unpackAnnualEntry("10077643 2026-05-12 nobody 2025 stored"),
    ).toBeNull();

    const old: AnnualEntry = { ...stored, filed: "2024-05-01" };
    expect(
      nextAnnuals(
        { "10050000": old, "10077643": pending },
        [{ docId: "10077643", entry: stored }],
        TODAY,
      ),
    ).toEqual({
      "10077643": stored,
    });
  });

  it("travel in the ledger beside the PTRs, which keep their own six-month prune", () => {
    const ledger = nextLedger(
      emptyLedger(),
      {
        stored: [{ docId: "20016861", filed: "2026-10-20" }],
        pending: [],
        attempted: [],
        indexes: [],
        annuals: [
          {
            docId: "10077643",
            entry: {
              filed: "2026-04-06",
              member: "A000370",
              year: 2025,
              state: "stored",
            },
          },
        ],
      },
      TODAY,
      NOW,
    );
    // Filed before the PTRs' six-month cut-off, and kept anyway.
    expect(ledger.annuals["10077643"]).toMatchObject({ state: "stored" });
    expect(
      unpackLedger(JSON.parse(JSON.stringify(packLedger(ledger)))),
    ).toEqual(ledger);
  });
});

describe("holdings on the member document", () => {
  it("kept two years from the report", () => {
    expect(HOLDINGS_KEEP_DAYS).toBe(731);
    expect(holdingsCutoff(TODAY)).toBe("2024-10-31");
    expect(holdingsExpiry("2026-05-12")).toBe(
      Date.parse("2028-05-13T00:00:00Z"),
    );
  });

  it("an amendment replaces the original; an older report never goes back over a newer one", () => {
    const original = withHoldings(
      null,
      ADAMS,
      holdings("10077643", "2026-05-12"),
      TODAY,
      NOW,
    )!;
    expect(original).toMatchObject({
      member: ADAMS,
      filings: [],
      holdings: { docId: "10077643" },
    });
    expect(original.expireAt).toBe(holdingsExpiry("2026-05-12"));

    const amended = withHoldings(
      original,
      ADAMS,
      holdings("10079640", "2026-06-02", { kind: "amendment" }),
      TODAY,
      NOW,
    );
    expect(amended?.holdings?.docId).toBe("10079640");
    expect(
      withHoldings(
        amended,
        ADAMS,
        holdings("10077643", "2026-05-12"),
        TODAY,
        NOW,
      ),
    ).toBeNull();
    // The year before is older whatever its filing date.
    expect(
      withHoldings(
        amended,
        ADAMS,
        holdings("10090000", "2026-10-01", { year: 2024 }),
        TODAY,
        NOW,
      ),
    ).toBeNull();
  });

  it("a PTR rebuild keeps the holdings and their longer expiry, and the document round-trips", () => {
    const prior = withHoldings(
      null,
      ADAMS,
      holdings("10077643", "2026-05-12"),
      TODAY,
      NOW,
    )!;
    const rebuilt = rebuildMember(prior, ADAMS, [], TODAY, NOW);
    expect(rebuilt.holdings).toEqual(prior.holdings);
    expect(rebuilt.expireAt).toBe(holdingsExpiry("2026-05-12"));
    expect(
      unpackMember(JSON.parse(JSON.stringify(packMember(rebuilt)))),
    ).toEqual(rebuilt);
    // Without holdings the document is the PTRs' alone, as before.
    expect(
      unpackMember(
        JSON.parse(
          JSON.stringify(packMember({ ...rebuilt, holdings: undefined })),
        ),
      ),
    ).not.toHaveProperty("holdings");
  });
});
