import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  isElectronicAnnual,
  readHouseAnnual,
  valueBandOf,
  VALUE_BANDS,
  type HouseAnnual,
} from "./houseAnnual";
import type { TextItem } from "./houseReport";

/*
 * Every fixture is the text-item array of a real electronic annual report
 * from the House's 2025 index, as `sources/houseClerk.ts` produces it from
 * the Clerk's PDF — one per shape measured across the 425 electronic annuals
 * and amendments. Each test asserts the self-check (rows read = value cells)
 * as well as the fields, so a change that loses or merges a row fails loudly.
 */

const items = (docId: string): TextItem[] =>
  JSON.parse(
    readFileSync(
      new URL(`./fixtures/house/${docId}.json`, import.meta.url),
      "utf8",
    ),
  );

/** The report, asserted electronic and fully read with nothing flagged. */
function read(docId: string): Extract<HouseAnnual, { paper: false }> {
  const annual = readHouseAnnual(docId, items(docId));
  if (annual.paper) throw new Error(`${docId} read as paper`);
  expect(annual.read).toBe(annual.expected);
  expect(annual.assets.every((a) => !a.unread)).toBe(true);
  return annual;
}

describe("readHouseAnnual", () => {
  it("a small annual: the header and both assets, a value wrapped onto two lines joined", () => {
    const annual = read("10077643");
    expect(annual).toMatchObject({
      pages: 2,
      scheduleA: "table",
      expected: 2,
      read: 2,
    });
    expect(annual.header).toEqual({
      filer: {
        name: "Hon. Alma Shealey Adams",
        status: "member",
        seat: "NC12",
        state: "NC",
        district: 12,
      },
      filingType: "Annual Report",
      kind: "annual",
      year: 2025,
      filed: "2026-05-12",
    });
    expect(annual.assets).toEqual([
      {
        page: 1,
        asset: "North Carolina Legislative Retirement System Plan [PE]",
        assetType: "PE",
        value: "$15,001 - $50,000",
        valueBand: 3,
        incomeTypes: ["Tax-Deferred"],
      },
      {
        page: 1,
        asset: "TIAA-CREF Annuity Account [PE]",
        assetType: "PE",
        value: "$250,001 - $500,000",
        valueBand: 6,
        incomeTypes: ["Tax-Deferred"],
      },
    ]);
    // Schedule C's income sources, under the table's footnote, are not assets.
    expect(
      annual.assets.some((a) => /Pension Income|\$13,482/.test(a.asset)),
    ).toBe(false);
  });

  it("a large multi-page annual: accounts, every owner code, and a name cut by a page break", () => {
    const annual = read("10081536");
    expect(annual).toMatchObject({ pages: 6, expected: 42, read: 42 });
    expect(annual.assets.map((a) => a.owner ?? "-").join(" ")).toBe(
      "SP - SP - SP - - - - JT JT JT JT JT JT JT JT - DC DC DC DC JT - - - JT - SP SP SP SP SP SP SP SP SP SP SP SP SP SP",
    );
    expect(annual.assets.filter((a) => a.subholding)).toHaveLength(38);
    // `Child's Trust 1 ⇒` is the last line of page 2; the holding's name is the first of page 3.
    const cut = annual.assets.filter((a) => a.subholding === "Child's Trust 1");
    expect(cut.map((a) => [a.page, a.asset, a.owner, a.value])).toEqual([
      [2, "Cash [BA]", "DC", "$1 - $1,000"],
      [
        2,
        "CompoSecure, Inc. - Class A Common Stock (CMPO) [ST]",
        "DC",
        "$15,001 - $50,000",
      ],
      [2, expect.stringMatching(/\[[A-Z0-9]{2}\]$/), "DC", "$1,001 - $15,000"],
    ]);
    expect(annual.assets.find((a) => a.ticker === "RHLD")).toMatchObject({
      asset: "Resolute Holdings Management - Common Stock (RHLD) [ST]",
      subholding: "Charles Schwab Brokerage Account 1",
      assetType: "ST",
      valueBand: 5,
      incomeTypes: ["None"],
    });
    expect(
      annual.assets.filter((a) => a.assetType === "ST").every((a) => a.ticker),
    ).toBe(true);
  });

  it("a value cut by a page break: its second half, at the top of the next page, stays with its row", () => {
    const annual = read("10077771");
    expect(annual).toMatchObject({ expected: 12, read: 12 });
    expect(annual.assets.find((a) => a.asset === "Frontier Labs [OL]")).toEqual(
      {
        page: 1,
        asset: "Frontier Labs [OL]",
        assetType: "OL",
        value: "$1,000,001 - $5,000,000",
        valueBand: 8,
        incomeTypes: ["None"],
        description: "Land, building, and business in Brown County MN.",
        location: "Brown, MN, US",
      },
    );
  });

  it("Description and Location sub-lines, and a description continued over a page break", () => {
    const annual = read("10076954");
    expect(annual).toMatchObject({ pages: 5, expected: 18, read: 18 });
    expect(annual.assets[2]).toMatchObject({
      asset: "Timmons & Company, LLC [OL]",
      value: "None",
      valueBand: 0,
      location: "Greenville, SC, US",
      description:
        "100-percent interest in Law Firm. Operations have ceased although the LLC still exists. No reportable 2025 activity.",
    });
    const land = annual.assets.find((a) =>
      a.description?.startsWith("KPWT held a 100-percent interest"),
    );
    expect(land?.description).toMatch(
      /owned through KPWT Holdings, LLC and transferred on July 1, 2025 .* KPWT Holdings, LLC entry\.$/,
    );
    // The continuation is the description's, never the next asset's name.
    expect(
      annual.assets.some((a) =>
        a.asset.startsWith("KPWT Holdings, LLC and transferred"),
      ),
    ).toBe(false);
    // Two levels of account: everything before the last arrow.
    expect(
      annual.assets.find((a) => a.asset === "Commercial Land [RP]")?.subholding,
    ).toBe("KPWT Holdings, LLC ⇒ Pain Alley, LLC");
  });

  it("exact-dollar values, None and Undetermined are kept as filed", () => {
    const annual = read("10081126");
    expect(annual).toMatchObject({ expected: 36, read: 36 });
    const [book, amcor, amcorChild, ango] = annual.assets;
    expect(book).toMatchObject({
      assetType: "IP",
      value: "Undetermined",
      incomeTypes: ["Royalties"],
      income: "None",
    });
    expect(book.valueBand).toBeUndefined();
    expect(amcor).toMatchObject({ ticker: "AMCR", value: "$1,251.00" });
    expect(amcor.valueBand).toBeUndefined();
    expect(amcor.owner).toBeUndefined();
    expect(amcorChild).toMatchObject({
      owner: "DC",
      value: "$2,085.00",
      income: "$1 - $200",
    });
    expect(ango).toMatchObject({
      value: "None",
      valueBand: 0,
      incomeTypes: ["Capital Gains"],
      income: "$1,001 - $2,500",
    });
  });

  it("a filer's own codes in the name: the generator's, the last, is the type, and a code-only line closes the name", () => {
    const annual = read("10078065");
    expect(annual).toMatchObject({ expected: 25, read: 25 });
    expect(annual.assets[2]).toMatchObject({
      asset: "457 Nationwide Retirement Plan > AMCAP Fund (RAFGX) [MF] [MF]",
      assetType: "MF",
      ticker: "RAFGX",
    });
    // `…Fixed Fund[MF]` ends one line and `[MF]` is the next: one asset, not two.
    expect(annual.assets[3]).toMatchObject({
      asset: "457 Nationwide Retirement Plan > Nationwide Fixed Fund[MF] [MF]",
      value: "$100,001 - $250,000",
      valueBand: 5,
    });
    expect(annual.assets.some((a) => a.asset === "[MF]")).toBe(false);
    // `>` is the filer's own text, not the generator's arrow: no account is split off.
    expect(annual.assets[3].subholding).toBeUndefined();
  });

  it("an amendment says so in its header, and reads like the annual it replaces", () => {
    const annual = read("10079929");
    expect(annual.header).toMatchObject({
      kind: "amendment",
      filingType: "Amendment Report",
      year: 2025,
      filed: "2026-06-02",
    });
    expect(annual.assets[1]).toMatchObject({
      asset: "Kissimmee House [RP]",
      valueBand: 6,
      location: "Kissimmee, FL, US",
    });
  });

  it("a candidate's amended report, which the index also files as A, is not a member's annual", () => {
    const annual = readHouseAnnual("10068942", items("10068942"));
    if (annual.paper) throw new Error("paper");
    expect(annual.header).toMatchObject({
      kind: "other",
      filingType: "Amendment Report",
      periodCovered: "01/01/2024– 04/15/2025",
    });
    expect(annual.header.filer.unread).toEqual([
      { field: "status", text: "Congressional Candidate" },
    ]);
  });

  it('"None disclosed." is a report with no assets — not a table that failed to read', () => {
    const annual = read("10075175");
    expect(annual).toMatchObject({
      scheduleA: "none-disclosed",
      expected: 0,
      read: 0,
      assets: [],
    });
    expect(annual.header.kind).toBe("annual");
  });

  it("a paper report is not read at all", () => {
    expect(readHouseAnnual("9116162", items("10077643"))).toEqual({
      docId: "9116162",
      paper: true,
    });
  });
});

/** The small annual's header line, then one row's strings. */
function table(rows: TextItem[]): TextItem[] {
  const header: [string, number][] = [
    ["Asset", 25.3],
    ["Owner", 281.8],
    ["Value of Asset", 320.8],
    ["Income Type(s)", 403.3],
    ["Income", 485.8],
    ["Tx. >", 533.8],
  ];
  return [
    { page: 1, x: 21.7, y: 351, text: 'S A: A "U" I' },
    ...header.map(([text, x]) => ({ page: 1, x, y: 374.2, text })),
    { page: 1, x: 533.8, y: 385.5, text: "$1,000?" },
    ...rows,
  ];
}

describe("readHouseAnnual: what a row cannot fill is flagged, never dropped", () => {
  it("keeps a row with an unknown owner, a blank value and no code, and says which, with the raw text", () => {
    const annual = readHouseAnnual(
      "10070001",
      table([
        { page: 1, x: 25.2, y: 407.2, text: "Apple Inc. (AAPL)" },
        { page: 1, x: 281.6, y: 407.2, text: "XX" },
        { page: 1, x: 403.2, y: 407.2, text: "Dividends" },
      ]),
    );
    if (annual.paper) throw new Error("paper");
    expect(annual.assets).toEqual([
      {
        page: 1,
        asset: "Apple Inc. (AAPL)",
        ticker: "AAPL",
        value: "",
        incomeTypes: ["Dividends"],
        unread: [
          { field: "asset", text: "Apple Inc. (AAPL)" },
          { field: "owner", text: "XX" },
          { field: "value", text: "" },
        ],
      },
    ]);
    // No value cell, so the check expects none and finds one row: partly read, not complete.
    expect(annual).toMatchObject({ expected: 0, read: 1 });
    expect(annual.header.unread?.map((u) => u.field)).toEqual([
      "filingType",
      "year",
      "filed",
    ]);
    expect(annual.header.kind).toBe("other");
  });

  it("fails the check when two rows merge — a value cell with no row of its own", () => {
    const annual = readHouseAnnual(
      "10070002",
      table([
        { page: 1, x: 25.2, y: 407.2, text: "Apple Inc. (AAPL) [ST]" },
        { page: 1, x: 320.7, y: 407.2, text: "$1,001 - $15,000" },
        // A second asset whose name did not survive, only its value.
        { page: 1, x: 320.7, y: 441.7, text: "$15,001 - $50,000" },
      ]),
    );
    if (annual.paper) throw new Error("paper");
    expect(annual).toMatchObject({ expected: 2, read: 1 });
  });

  it('no table and no "None disclosed." is not-found: nothing is known', () => {
    const annual = readHouseAnnual("10070003", [
      { page: 1, x: 21.7, y: 351, text: 'S A: A "U" I' },
    ]);
    if (annual.paper) throw new Error("paper");
    expect(annual).toMatchObject({
      scheduleA: "not-found",
      expected: 0,
      read: 0,
    });
  });
});

describe("valueBandOf", () => {
  it("reads Schedule A's thirteen steps, which are not the PTR's", () => {
    expect(VALUE_BANDS).toHaveLength(13);
    expect(valueBandOf("None")).toBe(0);
    expect(valueBandOf("$1 - $1,000")).toBe(1);
    expect(valueBandOf("$1,001 - $15,000")).toBe(2);
    expect(valueBandOf("$1,000,001 -  $5,000,000")).toBe(8);
    expect(valueBandOf("Spouse/DC Over $1,000,000")).toBe(12);
    expect(valueBandOf("$1,251.00")).toBeUndefined();
    expect(valueBandOf("Undetermined")).toBeUndefined();
  });
});

describe("isElectronicAnnual", () => {
  it("eight digits starting 100 is electronic; the 911 range is paper", () => {
    expect(isElectronicAnnual("10075701")).toBe(true);
    expect(isElectronicAnnual("9116162")).toBe(false);
    expect(isElectronicAnnual("20016861")).toBe(false);
  });
});
