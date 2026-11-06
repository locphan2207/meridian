import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  DOC_CEILING,
  READS_PER_RUN,
  docBytes,
  emptyLedger,
  expiryOf,
  fits,
  inRetention,
  isShown,
  lastDayOf,
  linkSymbol,
  namesAgree,
  nextLedger,
  lastChecked,
  packLedger,
  packMemberYear,
  packMonth,
  packRow,
  planRun,
  rebuildMember,
  rebuildMemberYear,
  rebuildMonth,
  resolveAmendments,
  retentionCutoff,
  rowsOf,
  unpackLedger,
  unpackMemberYear,
  unpackMonth,
  unpackRow,
  type PackRow,
  type StoredFiling,
} from "./congressArchive";
import type { CongressMember } from "./congressMembers";
import { readHousePtr, type TextItem } from "./houseReport";

const TODAY = "2026-11-01";
const NOW = Date.parse("2026-11-01T12:00:00Z");

const row = (over: Partial<PackRow> & Pick<PackRow, "filing">): PackRow => ({
  index: 0,
  filed: "2026-09-01",
  member: "M000001",
  traded: "2026-08-05",
  type: "P",
  band: 0,
  amount: "$1,001 - $15,000",
  asset: "Organon & Co. Common Stock (OGN) [ST]",
  assetType: "ST",
  ticker: "OGN",
  ...over,
});

const filing = (
  over: Partial<StoredFiling> & Pick<StoredFiling, "docId">,
): StoredFiling => ({
  id: `H-${over.docId}`,
  chamber: "house",
  year: 2026,
  filed: "2026-09-01",
  url: `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/${over.docId}.pdf`,
  filedAs: { last: "Doe", first: "Jane", seat: "CA11" },
  member: "M000001",
  state: "read",
  storedAt: NOW,
  expireAt: expiryOf(over.filed ?? "2026-09-01"),
  ...over,
});

describe("retention: six months, from the filing date", () => {
  it("keeps 184 days, so six calendar months read on any day are whole", () => {
    expect(retentionCutoff(TODAY)).toBe("2026-05-01");
    expect(retentionCutoff("2027-01-01")).toBe("2026-07-01");
    expect(inRetention("2026-05-01", TODAY)).toBe(true);
    expect(inRetention("2026-04-30", TODAY)).toBe(false);
  });

  it("expires a document the day after the last day it is kept", () => {
    // Filed 1 May: kept through 1 November, deletable from 2 November.
    expect(new Date(expiryOf("2026-05-01")).toISOString().slice(0, 10)).toBe(
      "2026-11-02",
    );
  });

  it("knows the last day of a month", () => {
    expect(lastDayOf("2026-02")).toBe("2026-02-28");
    expect(lastDayOf("2028-02")).toBe("2028-02-29");
    expect(lastDayOf("2026-12")).toBe("2026-12-31");
  });
});

describe("linkSymbol: section 7", () => {
  const sec: Record<string, string> = {
    OGN: "Organon & Co.",
    SATS: "Strive, Inc.",
    "BRK-B": "BERKSHIRE HATHAWAY INC",
    AMZN: "AMAZON COM INC",
    GE: "GENERAL ELECTRIC CO",
  };
  const titleOf = (t: string) => sec[t];

  it("links a stock by the filer's own ticker when the names agree", () => {
    expect(
      linkSymbol(
        {
          asset: "Organon & Co. Common Stock (OGN) [ST]",
          assetType: "ST",
          ticker: "OGN",
        },
        titleOf,
      ),
    ).toEqual({
      symbol: "OGN",
    });
    expect(
      linkSymbol(
        {
          asset: "Amazon.com, Inc. - Common Stock (AMZN) [ST]",
          assetType: "ST",
          ticker: "AMZN",
        },
        titleOf,
      ),
    ).toEqual({
      symbol: "AMZN",
    });
  });

  it("links an option to its underlying", () => {
    expect(
      linkSymbol(
        { asset: "Organon & Co. (OGN) [OP]", assetType: "OP", ticker: "OGN" },
        titleOf,
      ),
    ).toEqual({ symbol: "OGN" });
  });

  it("reads a share class through the SEC's hyphen and writes the terminal's dot", () => {
    expect(
      linkSymbol(
        {
          asset: "Berkshire Hathaway Inc. Class B (BRK.B) [ST]",
          assetType: "ST",
          ticker: "BRK.B",
        },
        titleOf,
      ),
    ).toEqual({ symbol: "BRK.B" });
  });

  it("refuses a ticker whose company shares no significant word with the asset — SATS", () => {
    expect(
      linkSymbol(
        {
          asset: "EchoStar Corporation Class A (SATS) [ST]",
          assetType: "ST",
          ticker: "SATS",
        },
        titleOf,
      ),
    ).toEqual({
      unlinked: "name-disagrees",
      ticker: "SATS",
      title: "Strive, Inc.",
    });
    // A rename is refused too: a missing link costs a click, a wrong one the wrong chart.
    expect(namesAgree("GE Aerospace (GE) [ST]", "GENERAL ELECTRIC CO")).toBe(
      false,
    );
  });

  it("reports a ticker the SEC does not list, and never guesses one", () => {
    expect(
      linkSymbol(
        {
          asset: "Hologic, Inc. - Common Stock (HOLX) [ST]",
          assetType: "ST",
          ticker: "HOLX",
        },
        titleOf,
      ),
    ).toEqual({
      unlinked: "not-listed",
      ticker: "HOLX",
    });
  });

  it("does not try anything but stocks and options, or a row with no ticker", () => {
    expect(
      linkSymbol(
        { asset: "Organon bond (OGN) [CS]", assetType: "CS", ticker: "OGN" },
        titleOf,
      ),
    ).toBeNull();
    expect(
      linkSymbol({ asset: "US TREASUR NOTE [GS]", assetType: "GS" }, titleOf),
    ).toBeNull();
    expect(
      linkSymbol({ asset: "Organon & Co. [ST]", assetType: "ST" }, titleOf),
    ).toBeNull();
  });
});

describe("the compact row", () => {
  it("round-trips, and writes a band's amount as its index only", () => {
    const r = row({
      filing: "H-20030875",
      index: 3,
      owner: "SP",
      notified: "2026-08-07",
      symbol: "OGN",
      unread: ["owner"],
    });
    const packed = packRow(r);
    expect(packed).not.toContain("$1,001");
    expect(unpackRow(packed)).toEqual(r);
  });

  it("keeps an exact figure as filed, and an option's description", () => {
    const r = row({
      filing: "H-20030875",
      band: undefined,
      amount: "$823.45",
      assetType: "OP",
      description: "Call options; Strike price $240; Expires 12/19/2025",
      status: "amended",
      mark: "A:H-20030001#2",
    });
    delete r.band;
    expect(unpackRow(packRow(r))).toEqual(r);
  });

  it("cannot be broken by a tab in the text", () => {
    const r = row({ filing: "H-1", asset: "Odd\tName\nCo (OGN) [ST]" });
    expect(unpackRow(packRow(r))?.asset).toBe("Odd Name Co (OGN) [ST]");
  });

  it("drops a row it cannot read rather than half-reading it", () => {
    expect(unpackRow("H-1\t0\t2026-09-01")).toBeNull();
    expect(
      unpackRow(
        packRow(row({ filing: "H-1" })).replace(
          "\t0\t2026-09-01",
          "\t0\tSept 1",
        ),
      ),
    ).toBeNull();
    expect(unpackRow(packRow(row({ filing: "H-1", band: 11 })))).toBeNull();
    expect(unpackRow(42)).toBeNull();
  });

  it("carries every row of a real filing through the pack", () => {
    const items: TextItem[] = JSON.parse(
      readFileSync(
        new URL("./fixtures/house/20030875.json", import.meta.url),
        "utf8",
      ),
    );
    const ptr = readHousePtr("20030875", items);
    if (ptr.paper) throw new Error("paper");
    const rows = rowsOf(filing({ docId: "20030875", rows: ptr.rows }));
    expect(rows).toHaveLength(ptr.expected);
    expect(rows.map((r) => unpackRow(packRow(r)))).toEqual(rows);
    expect(rows.map((r) => r.status)).toEqual(["amended", "amended"]);
  });
});

describe("amendments: section 2", () => {
  const original = row({
    filing: "H-20035134",
    index: 11,
    filed: "2026-08-20",
  });
  const marksOf = (rows: PackRow[]) =>
    Object.fromEntries(resolveAmendments(rows));

  it("Amended with exactly one match replaces it", () => {
    const a = row({
      filing: "H-20035196",
      filed: "2026-09-10",
      status: "amended",
      band: 1,
    });
    expect(marksOf([original, a])).toEqual({
      "H-20035134#11": "R:H-20035196#0",
      "H-20035196#0": "A:H-20035134#11",
    });
    expect(
      [original, a]
        .map((r) => ({
          ...r,
          mark: resolveAmendments([original, a]).get(`${r.filing}#${r.index}`),
        }))
        .filter(isShown),
    ).toHaveLength(1);
  });

  it("Deleted with exactly one match hides it, and is not a trade itself", () => {
    const d = row({
      filing: "H-20035196",
      index: 1,
      filed: "2026-09-10",
      status: "deleted",
    });
    const marks = resolveAmendments([original, d]);
    expect(marks.get("H-20035134#11")).toBe("X:H-20035196#1");
    const shown = [original, d]
      .map((r) => ({ ...r, mark: marks.get(`${r.filing}#${r.index}`) }))
      .filter(isShown);
    expect(shown).toEqual([]);
  });

  it("matches on the asset name with case and punctuation ignored", () => {
    const a = row({
      filing: "H-2",
      filed: "2026-09-10",
      status: "amended",
      asset: "ORGANON & CO COMMON STOCK (OGN) [ST]",
    });
    expect(resolveAmendments([original, a]).get("H-2#0")).toBe(
      "A:H-20035134#11",
    );
  });

  it("no match stands on its own, marked amended", () => {
    const a = row({
      filing: "H-2",
      filed: "2026-09-10",
      status: "amended",
      traded: "2025-03-10",
    });
    expect(marksOf([original, a])).toEqual({
      "H-20035134#11": undefined,
      "H-2#0": "U",
    });
    expect(isShown({ ...a, mark: "U" })).toBe(true);
  });

  it("two candidates are no match — never the likeliest", () => {
    const twin = row({ filing: "H-20035135", filed: "2026-08-21" });
    const a = row({ filing: "H-2", filed: "2026-09-10", status: "amended" });
    expect(marksOf([original, twin, a])).toEqual({
      "H-20035134#11": undefined,
      "H-20035135#0": undefined,
      "H-2#0": "U",
    });
  });

  it("one original claimed by two amending rows is as ambiguous as two candidates", () => {
    const a = row({ filing: "H-2", filed: "2026-09-10", status: "amended" });
    const b = row({ filing: "H-3", filed: "2026-09-12", status: "amended" });
    expect(marksOf([original, a, b])).toEqual({
      "H-20035134#11": undefined,
      "H-2#0": "U",
      "H-3#0": "U",
    });
  });

  it("never amends a row filed after the amendment, or one in its own filing", () => {
    const later = row({ filing: "H-9", filed: "2026-10-01" });
    const own = row({ filing: "H-2", index: 1, filed: "2026-09-10" });
    const a = row({ filing: "H-2", filed: "2026-09-10", status: "amended" });
    expect(resolveAmendments([later, own, a]).get("H-2#0")).toBe("U");
  });
});

describe("rebuilding packs from the filings a run touched", () => {
  const original = filing({
    docId: "20035134",
    filed: "2026-08-20",
    rows: [
      {
        page: 1,
        asset: "Organon & Co. Common Stock (OGN) [ST]",
        assetType: "ST",
        ticker: "OGN",
        type: "P",
        kind: "purchase",
        traded: "2026-08-05",
        amount: "$1,001 - $15,000",
        band: 0,
        symbol: "OGN",
      },
    ],
  });
  const amendment = filing({
    docId: "20035196",
    filed: "2026-09-10",
    rows: [
      {
        page: 1,
        id: "2000115357",
        asset: "Organon & Co. Common Stock (OGN) [ST]",
        assetType: "ST",
        ticker: "OGN",
        type: "P",
        kind: "purchase",
        traded: "2026-08-05",
        amount: "$15,001 - $50,000",
        band: 1,
        status: "amended",
      },
    ],
  });

  it("is the same pack when the same filings are read twice", () => {
    const once = rebuildMemberYear(
      null,
      "M000001",
      2026,
      new Set([original.id]),
      rowsOf(original),
      TODAY,
      NOW,
    ).pack;
    const twice = rebuildMemberYear(
      once,
      "M000001",
      2026,
      new Set([original.id]),
      rowsOf(original),
      TODAY,
      NOW,
    ).pack;
    expect(twice).toEqual(once);
    const m1 = rebuildMonth(null, "2026-08", [original], new Map(), TODAY, NOW);
    expect(
      rebuildMonth(m1, "2026-08", [original], new Map(), TODAY, NOW),
    ).toEqual(m1);
  });

  it("marks the original when its amendment arrives, and names its month for a rewrite", () => {
    const first = rebuildMemberYear(
      null,
      "M000001",
      2026,
      new Set([original.id]),
      rowsOf(original),
      TODAY,
      NOW,
    ).pack;
    const { pack, changed } = rebuildMemberYear(
      first,
      "M000001",
      2026,
      new Set([amendment.id]),
      rowsOf(amendment),
      TODAY,
      NOW,
    );
    expect(pack.rows.map((r) => r.mark)).toEqual([
      "R:H-20035196#0",
      "A:H-20035134#0",
    ]);
    expect(changed.map((r) => `${r.filing}#${r.index}`)).toEqual([
      "H-20035134#0",
    ]);

    const marks = new Map(
      pack.rows.map((r) => [`${r.filing}#${r.index}`, r.mark]),
    );
    const august = rebuildMonth(
      rebuildMonth(null, "2026-08", [original], new Map(), TODAY, NOW),
      "2026-08",
      [amendment],
      marks,
      TODAY,
      NOW,
    );
    expect(august.rows.map((r) => r.mark)).toEqual(["R:H-20035196#0"]);
    expect(august.rows.filter(isShown)).toEqual([]);
  });

  it("matches an original that arrives after its amendment", () => {
    const first = rebuildMemberYear(
      null,
      "M000001",
      2026,
      new Set([amendment.id]),
      rowsOf(amendment),
      TODAY,
      NOW,
    ).pack;
    expect(first.rows[0].mark).toBe("U");
    const { pack, changed } = rebuildMemberYear(
      first,
      "M000001",
      2026,
      new Set([original.id]),
      rowsOf(original),
      TODAY,
      NOW,
    );
    expect(pack.rows.map((r) => r.mark)).toEqual([
      "R:H-20035196#0",
      "A:H-20035134#0",
    ]);
    // The amendment's month is not the run's, and still has to be rewritten.
    expect(changed.map((r) => r.filing)).toEqual(["H-20035196"]);
  });

  it("an amendment by a filer with no member match stands on its own", () => {
    const stray = { ...amendment, member: undefined };
    const month = rebuildMonth(null, "2026-09", [stray], new Map(), TODAY, NOW);
    expect(month.rows[0]).toMatchObject({ status: "amended", mark: "U" });
    expect(month.rows[0].member).toBeUndefined();
  });

  it("lists a paper filing in its month and its member with no rows", () => {
    const paper = filing({
      docId: "8221234",
      filed: "2026-10-03",
      state: "paper",
      rows: undefined,
    });
    const month = rebuildMonth(null, "2026-10", [paper], new Map(), TODAY, NOW);
    expect(month.rows).toEqual([]);
    expect(month.filings).toEqual([
      {
        id: "H-8221234",
        filed: "2026-10-03",
        state: "paper",
        year: 2026,
        member: "M000001",
        name: "Doe, Jane",
        seat: "CA11",
      },
    ]);
    const member: CongressMember = {
      id: "M000001",
      name: "Jane Doe",
      party: "D",
      chamber: "house",
      state: "CA",
      district: 11,
      current: true,
    };
    const doc = rebuildMember(null, member, [paper], TODAY, NOW);
    expect(doc.filings.map((f) => f.state)).toEqual(["paper"]);
    expect(doc.expireAt).toBe(expiryOf("2026-10-03"));
  });

  it("drops what has aged out of retention whenever a pack is rebuilt", () => {
    const old = filing({
      docId: "20020000",
      filed: "2026-04-20",
      rows: original.rows,
    });
    const kept = rebuildMemberYear(
      null,
      "M000001",
      2026,
      new Set([old.id]),
      rowsOf(old),
      "2026-10-01",
      NOW,
    ).pack;
    expect(kept.rows).toHaveLength(1);
    const later = rebuildMemberYear(
      kept,
      "M000001",
      2026,
      new Set([original.id]),
      rowsOf(original),
      TODAY,
      NOW,
    ).pack;
    expect(later.rows.map((r) => r.filing)).toEqual(["H-20035134"]);
    expect(
      rebuildMonth(
        rebuildMonth(null, "2026-04", [old], new Map(), "2026-10-01", NOW),
        "2026-04",
        [],
        new Map(),
        TODAY,
        NOW,
      ).filings,
    ).toEqual([]);
  });

  it("puts a row under its trade year, and a row with no trade date under its filing year", () => {
    const late = filing({
      docId: "20034224",
      filed: "2026-05-04",
      rows: [
        { ...original.rows![0], traded: "2025-12-30" },
        {
          ...original.rows![0],
          traded: undefined,
          unread: [{ field: "date", text: "" }],
        },
      ],
    });
    const y2025 = rebuildMemberYear(
      null,
      "M000001",
      2025,
      new Set([late.id]),
      rowsOf(late),
      TODAY,
      NOW,
    ).pack;
    const y2026 = rebuildMemberYear(
      null,
      "M000001",
      2026,
      new Set([late.id]),
      rowsOf(late),
      TODAY,
      NOW,
    ).pack;
    expect(y2025.rows.map((r) => r.index)).toEqual([0]);
    expect(y2026.rows.map((r) => r.index)).toEqual([1]);
    expect(y2026.rows[0].unread).toEqual(["date"]);
  });

  it("round-trips the packed month and member-year", () => {
    const month = rebuildMonth(
      null,
      "2026-09",
      [amendment],
      new Map(),
      TODAY,
      NOW,
    );
    expect(
      unpackMonth(packMonth(month) as unknown as Record<string, unknown>),
    ).toEqual(month);
    const year = rebuildMemberYear(
      null,
      "M000001",
      2026,
      new Set([amendment.id]),
      rowsOf(amendment),
      TODAY,
      NOW,
    ).pack;
    expect(
      unpackMemberYear(
        packMemberYear(year) as unknown as Record<string, unknown>,
      ),
    ).toEqual(year);
  });
});

describe("the run plan and the ledger", () => {
  const e = (docId: string, filed: string, filingType = "P") => ({
    docId,
    filed,
    filingType,
    year: 2026,
  });

  it("takes PTRs inside retention the ledger does not hold, oldest first, at most forty", () => {
    const entries = [
      e("20035000", "2026-10-29"),
      e("20031000", "2026-05-02"),
      e("20030000", "2026-04-30"),
      e("10070000", "2026-05-15", "O"),
      e("20032000", "2026-06-01"),
      e("20032000", "2026-06-01"),
      e("8221234", "2026-05-02"),
    ];
    const ledger = { ...emptyLedger(), read: { "20032000": "2026-06-01" } };
    const plan = planRun(entries, ledger, TODAY);
    expect(plan.todo.map((x) => x.docId)).toEqual([
      "20031000",
      "8221234",
      "20035000",
    ]);
    expect(plan).toMatchObject({ backlog: 0, candidates: 4 });

    const many = Array.from({ length: 95 }, (_, i) =>
      e(String(20030000 + i), "2026-07-01"),
    );
    const big = planRun(many, emptyLedger(), TODAY);
    expect(big.todo).toHaveLength(READS_PER_RUN);
    expect(big.backlog).toBe(55);
  });

  it("is a set of ids, so a late-indexed filing dated before the newest is still read", () => {
    const ledger = { ...emptyLedger(), read: { "20035000": "2026-10-29" } };
    expect(
      planRun(
        [e("20035000", "2026-10-29"), e("20034001", "2026-10-01")],
        ledger,
        TODAY,
      ).todo.map((x) => x.docId),
    ).toEqual(["20034001"]);
  });

  it("adds what was stored, prunes what aged out, and keeps 404s until they are stored or answer", () => {
    const prior = {
      ...emptyLedger(),
      read: { "20020000": "2026-04-01", "20031000": "2026-05-02" },
      pending: {
        "20033000": { filed: "2026-10-20", since: "2026-10-28" },
        "20033001": { filed: "2026-10-20", since: "2026-10-28" },
      },
    };
    const next = nextLedger(
      prior,
      {
        stored: [{ docId: "20035000", filed: "2026-10-29" }],
        pending: [
          { docId: "20033000", filed: "2026-10-20", since: "2026-10-28" },
        ],
        attempted: ["20033000", "20033001", "20035000"],
        indexes: [],
      },
      TODAY,
      NOW,
    );
    expect(next.read).toEqual({
      "20031000": "2026-05-02",
      "20035000": "2026-10-29",
    });
    expect(next.pending).toEqual({
      "20033000": { filed: "2026-10-20", since: "2026-10-28" },
    });
    expect(next.through).toBe("2026-10-29");
  });

  it("keeps an index's validators only once that year has nothing left to read", () => {
    const stamp = {
      etag: '"df2c9ca36e68dd1:0"',
      lastModified: "Fri, 30 Oct 2026 13:00:29 GMT",
    };
    const run = (drained: boolean, notModified = false) =>
      nextLedger(
        { ...emptyLedger(), indexes: { "2026": { etag: '"old"' } } },
        {
          stored: [],
          pending: [],
          attempted: [],
          indexes: [
            { year: 2026, drained, notModified, ...(notModified ? {} : stamp) },
          ],
        },
        TODAY,
        NOW,
      ).indexes;
    expect(run(true)).toEqual({ "2026": stamp });
    expect(run(false)).toEqual({});
    expect(run(false, true)).toEqual({ "2026": { etag: '"old"' } });
  });

  it("round-trips the packed ledger", () => {
    const l = nextLedger(
      emptyLedger(),
      {
        stored: [{ docId: "20035000", filed: "2026-10-29" }],
        pending: [
          { docId: "20033000", filed: "2026-10-20", since: "2026-10-28" },
        ],
        attempted: [],
        indexes: [
          { year: 2026, drained: false, notModified: false, lastModified: "x" },
        ],
      },
      TODAY,
      NOW,
    );
    expect(
      unpackLedger(packLedger(l) as unknown as Record<string, unknown>),
    ).toEqual(l);
  });

  it("carries the heartbeat, and falls back to the last change for a ledger written before it", () => {
    const l = { ...emptyLedger(), updatedAt: NOW - 86_400_000, checkedAt: NOW };
    const back = unpackLedger(
      packLedger(l) as unknown as Record<string, unknown>,
    )!;
    expect(back.checkedAt).toBe(NOW);
    expect(lastChecked(back)).toBe(NOW);

    const old = unpackLedger({
      ...packLedger(emptyLedger()),
      updatedAt: NOW - 5,
    } as unknown as Record<string, unknown>)!;
    expect(old.checkedAt).toBeUndefined();
    expect(lastChecked(old)).toBe(NOW - 5);
  });
});

describe("sizes against the 1 MiB ceiling", () => {
  it("holds the heaviest member-year measured — 1,371 rows — at under a quarter of it", () => {
    const rows = Array.from({ length: 1371 }, (_, i) =>
      row({
        filing: `H-2003${String(i % 90).padStart(4, "0")}`,
        index: i,
        owner: "SP",
        notified: "2026-08-07",
        symbol: "OGN",
        asset:
          "Alibaba Group Holding Limited American Depositary Shares (BABA) [ST]",
      }),
    );
    const pack = packMemberYear({
      member: "M001136",
      year: 2025,
      rows,
      updatedAt: NOW,
      expireAt: NOW,
    });
    const bytes = docBytes(pack);
    // Counted as JSON, where each tab is two bytes; Firestore stores one.
    expect(bytes / 1371).toBeLessThan(200);
    expect(bytes).toBeLessThan(DOC_CEILING / 4);
    expect(fits(pack)).toBe(true);
  });

  it("refuses a document that would not fit", () => {
    expect(fits({ rows: ["x".repeat(DOC_CEILING)] })).toBe(false);
  });
});
