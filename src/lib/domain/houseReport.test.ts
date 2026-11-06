import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  readHousePtr,
  usDate,
  type HousePtr,
  type TextItem,
} from "./houseReport";

/*
 * Every fixture is the text-item array of a real electronic PTR, as
 * `sources/houseClerk.ts` produces it from the Clerk's PDF — one per shape
 * `design/politicians.md` (section 9) found in the 840 filings of 2025–26.
 * Each test asserts the self-check (rows read = `Filing Status` lines) as
 * well as the fields, so a change that loses a row fails loudly.
 */

const items = (docId: string): TextItem[] =>
  JSON.parse(
    readFileSync(
      new URL(`./fixtures/house/${docId}.json`, import.meta.url),
      "utf8",
    ),
  );

/** The filing, asserted electronic and fully read. */
function read(docId: string): Extract<HousePtr, { paper: false }> {
  const ptr = readHousePtr(docId, items(docId));
  if (ptr.paper) throw new Error(`${docId} read as paper`);
  expect(ptr.read).toBe(ptr.expected);
  expect(ptr.rows.every((r) => !r.unread)).toBe(true);
  return ptr;
}

describe("readHousePtr", () => {
  it("one row: the filer block and every field", () => {
    const ptr = read("20016861");
    expect(ptr).toMatchObject({ pages: 1, expected: 1, read: 1 });
    expect(ptr.filer).toEqual({
      name: "Hon. John McGuire",
      status: "member",
      seat: "VA05",
      state: "VA",
      district: 5,
    });
    expect(ptr.rows).toEqual([
      {
        page: 1,
        owner: "SP",
        asset: "UnitedHealth Group Incorporated Common Stock (UNH) [ST]",
        assetType: "ST",
        ticker: "UNH",
        type: "P",
        kind: "purchase",
        traded: "2025-04-10",
        notified: "2025-05-15",
        amount: "$1,001 - $15,000",
        band: 0,
        status: "new",
        subholding: "Merrill Lynch SEP IRA",
      },
    ]);
  });

  it("many pages: columns measured on each page, and the section after the table left out", () => {
    const ptr = read("20033574");
    expect(ptr).toMatchObject({ pages: 4, expected: 12, read: 12 });
    expect(ptr.rows.map((r) => r.page)).toEqual([
      1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3,
    ]);
    expect(ptr.rows[0]).toMatchObject({ ticker: "BRK.B", kind: "sale" });
    expect(ptr.rows.filter((r) => r.ticker === "K")).toHaveLength(1);
  });

  it("a row cut by a page break: its ticker and the second half of its range are stitched back", () => {
    const ptr = read("20034034");
    expect(ptr).toMatchObject({ pages: 2, expected: 8, read: 8 });
    expect(ptr.rows.at(-1)).toMatchObject({
      page: 1,
      asset: "Verizon Communications Inc. Common Stock (VZ) [ST]",
      ticker: "VZ",
      kind: "sale",
      amount: "$15,001 - $50,000",
      band: 1,
      status: "new",
    });
    // A blank owner column is absent, never "Self".
    expect(ptr.rows.every((r) => r.owner === undefined)).toBe(true);
  });

  it("S (partial) and E, with descriptions and a location", () => {
    const ptr = read("20034563");
    expect(ptr.rows.map((r) => [r.type, r.kind])).toEqual([
      ["E", "exchange"],
      ["S (partial)", "partial-sale"],
    ]);
    expect(ptr.rows[0]).toMatchObject({
      asset: "Hologic, Inc. [PS]",
      assetType: "PS",
      location: "US",
    });
    expect(ptr.rows[0].ticker).toBeUndefined();
    expect(ptr.rows[0].description).toMatch(
      /^Exchange of Hologic, Inc\. common stock \(HOLX\) for .* in 2026-27\.$/,
    );
    expect(ptr.rows[1].ticker).toBe("HOLX");
  });

  it("an option: the underlying ticker, [OP], and the description kept as text", () => {
    const ptr = read("20034836");
    expect(ptr.rows[0]).toMatchObject({
      owner: "SP",
      asset: "Intel Corporation - Common Stock (INTC) [OP]",
      assetType: "OP",
      ticker: "INTC",
      amount: "$1,000,001 - $5,000,000",
      band: 6,
      description:
        "Purchased 200 call options with a strike price of $50 and an expiration date of 3/19/27.",
    });
    expect(ptr.rows[1]).toMatchObject({ ticker: "UBER", band: 5 });
  });

  it("a Treasury: the CUSIP stays in the asset text and is not read as a ticker", () => {
    const [row] = read("20033589").rows;
    expect(row).toMatchObject({
      asset: "US TREASUR NOTE 3.75% DUE 08/15/27 (91282CLG4) [GS]",
      assetType: "GS",
    });
    expect(row.ticker).toBeUndefined();
  });

  it("an exact-dollar amount is kept as filed, with no band", () => {
    const [row] = read("20030236").rows;
    expect(row.amount).toBe("$823.45");
    expect(row.band).toBeUndefined();
    // Parentheses holding a fund's name are not a ticker either.
    expect(row.asset).toBe(
      "New Water Capital Partners II, LP (GLAS Funds, LP) [HN]",
    );
    expect(row.ticker).toBeUndefined();
  });

  it("Amended rows print the transaction ID they amend", () => {
    const ptr = read("20030875");
    expect(ptr.rows.map((r) => [r.status, r.id, r.ticker])).toEqual([
      ["amended", "2000114315", "BABA"],
      ["amended", "2000128986", "WBD"],
    ]);
    // A three-line asset name, joined.
    expect(ptr.rows[0].asset).toBe(
      "Alibaba Group Holding Limited American Depositary Shares each representing eight Ordinary share (BABA) [ST]",
    );
  });

  it("Deleted rows, filed by a Former Member", () => {
    const ptr = read("20029046");
    expect(ptr.filer).toEqual({
      name: "Hon. Kathy Manning",
      status: "former-member",
      seat: "NC06",
      state: "NC",
      district: 6,
    });
    expect(ptr.rows.map((r) => [r.status, r.id, r.traded, r.band])).toEqual([
      ["deleted", "2000115357", "2024-01-05", 5],
      ["deleted", "2000115358", "2024-01-16", 1],
    ]);
  });

  it("a wrapped comment: its continuation lines stay in the comment, out of the asset", () => {
    const [row] = read("20030886").rows;
    expect(row.asset).toBe("Planet Labs PBC Class A Common Stock (PL) [ST]");
    expect(row.comments).toBe(
      "This position was sold at a loss on 3/27/2025 as part of my divestments to avoid possible conflicts of interest. " +
        "This PTR is being submitted to ensure full transparency and compliance with all disclosure requirements. " +
        "As of 3/28/2025, neither I nor my wife hold any single company publicly-traded stocks.",
    );
  });

  it("a paper filing is not read at all", () => {
    expect(readHousePtr("8221322", items("20016861"))).toEqual({
      docId: "8221322",
      paper: true,
    });
    expect(readHousePtr("9115765", [])).toEqual({
      docId: "9115765",
      paper: true,
    });
  });
});

/** The one-row filing's table, cut down to its header line and the row's strings. */
function table(row: TextItem[]): TextItem[] {
  const header: [string, number][] = [
    ["ID", 25.3],
    ["Owner", 65.1],
    ["Asset", 104.1],
    ["Transaction", 263.1],
    ["Date", 327.6],
    ["Notification", 383.1],
    ["Date", 383.1],
    ["Amount", 447.6],
    ["Cap.", 525.6],
  ];
  return [
    ...header.map(([text, x]) => ({ page: 1, x, y: 288.7, text })),
    ...row,
  ];
}

describe("readHousePtr: what a row cannot fill is flagged, never dropped", () => {
  it("splits a type the text layer ran into the asset name back off", () => {
    const ptr = readHousePtr(
      "20030292",
      table([
        {
          page: 1,
          x: 103.9,
          y: 333,
          text: "NiSource Inc Common Stock (NI) [ST] S (partial)",
        },
        { page: 1, x: 327.4, y: 333, text: "06/02/2025" },
        { page: 1, x: 382.9, y: 333, text: "06/02/2025" },
        { page: 1, x: 447.4, y: 333, text: "$1,001 - $15,000" },
        { page: 1, x: 103.8, y: 360.7, text: "F S: New" },
      ]),
    );
    if (ptr.paper) throw new Error("paper");
    expect(ptr).toMatchObject({ expected: 1, read: 1 });
    expect(ptr.rows[0]).toMatchObject({
      asset: "NiSource Inc Common Stock (NI) [ST]",
      type: "S (partial)",
      kind: "partial-sale",
    });
    expect(ptr.rows[0].unread).toBeUndefined();
  });

  it("keeps a row with an unreadable date and amount, and says which, with the raw text", () => {
    const ptr = readHousePtr(
      "20030001",
      table([
        { page: 1, x: 64.9, y: 333, text: "XX" },
        { page: 1, x: 103.9, y: 333, text: "Apple Inc. (AAPL) [ST]" },
        { page: 1, x: 262.9, y: 333, text: "P" },
        { page: 1, x: 327.4, y: 333, text: "13/45/2025" },
        { page: 1, x: 103.8, y: 360.7, text: "F S: Revised" },
      ]),
    );
    if (ptr.paper) throw new Error("paper");
    expect(ptr).toMatchObject({ expected: 1, read: 1 });
    expect(ptr.rows[0]).toMatchObject({
      asset: "Apple Inc. (AAPL) [ST]",
      ticker: "AAPL",
      kind: "purchase",
      amount: "",
    });
    expect(ptr.rows[0].traded).toBeUndefined();
    expect(ptr.rows[0].owner).toBeUndefined();
    expect(ptr.rows[0].unread).toEqual([
      { field: "owner", text: "XX" },
      { field: "date", text: "13/45/2025" },
      { field: "amount", text: "" },
      { field: "status", text: "Revised" },
    ]);
    // No header block: each field of it is flagged rather than guessed.
    expect(ptr.filer.unread?.map((u) => u.field)).toEqual([
      "name",
      "status",
      "seat",
    ]);
  });

  it("fails the self-check when a row has no anchor, rather than silently reading fewer", () => {
    const ptr = readHousePtr(
      "20030002",
      table([
        { page: 1, x: 103.9, y: 333, text: "Apple Inc. (AAPL) [ST]" },
        { page: 1, x: 262.9, y: 333, text: "P" },
        { page: 1, x: 327.4, y: 333, text: "01/13/2025" },
        { page: 1, x: 447.4, y: 333, text: "$1,001 - $15,000" },
        { page: 1, x: 103.8, y: 360.7, text: "F S: New" },
        // A second row whose type and date did not survive.
        {
          page: 1,
          x: 103.9,
          y: 399.7,
          text: "Microsoft Corporation (MSFT) [ST]",
        },
        { page: 1, x: 103.8, y: 427.5, text: "F S: New" },
      ]),
    );
    if (ptr.paper) throw new Error("paper");
    expect(ptr).toMatchObject({ expected: 2, read: 1 });
  });
});

describe("usDate", () => {
  it("reads MM/DD/YYYY and refuses what is not a date", () => {
    expect(usDate("01/13/2025")).toBe("2025-01-13");
    expect(usDate("02/30/2025")).toBeUndefined();
    expect(usDate("1/13/2025")).toBeUndefined();
    expect(usDate("")).toBeUndefined();
  });
});
