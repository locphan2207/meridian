import { describe, expect, it } from "vitest";

import { isCommonEquity } from "./equity";

/** Names exactly as Nasdaq's screener feed carried them on 20 October 2026. */
describe("isCommonEquity", () => {
  it.each([
    [
      "GOOGM",
      "Alphabet Inc. Depositary Shares representing a 1/20th Interest in a Share of Series A Mandatory Convertible Preferred Stock",
    ],
    [
      "GOOGN",
      "Alphabet Inc. Depositary Shares representing a 1/20th Interest in a Share of Series B Mandatory Convertible Preferred Stock",
    ],
    ["CCZ", "Comcast Holdings ZONES"],
    ["TBB", "AT&T Inc. 5.350% Global Notes due 2066"],
    [
      "BRKRP",
      "Bruker Corporation 6.375% Mandatory Convertible Preferred Stock Series A",
    ],
    [
      "AGNCN",
      "AGNC Investment Corp. Depositary Shares Each Representing a 1/1000th Interest in a Share of 7.00% Series C Fixed-To-Floating Rate Cumulative Redeemabl",
    ],
    ["STRF", "Strategy Inc 10.00% Series A Perpetual Strife Preferred Stock"],
    [
      "BNH",
      "Brookfield Finance Inc. 4.625% Subordinated Notes due October 16 2080",
    ],
    [
      "DUKB",
      "Duke Energy Corporation 5.625% Junior Subordinated Debentures due 2078",
    ],
    [
      "EAI",
      "Entergy Arkansas LLC First Mortgage Bonds 4.875% Series Due September 1 2066",
    ],
    ["SOMN", "Southern Company (The) 2025 Series A Corporate Units"],
    ["BTSGU", "BrightSpring Health Services Inc. Tangible Equity Unit"],
    [
      "BPYPM",
      "Brookfield Property Partners L.P. 6.25% Class A Cumulative Redeemable Preferred Units Series 1",
    ],
    [
      "OPENW",
      "Opendoor Technologies Inc  Series K Warrants each whole warrant exercisable to purchase one share of Common Stock at an exercise price of $9",
    ],
    [
      "HAVAR",
      "Harvard Ave Acquisition Corporation Rights that convert on a 1/10th of 1 basis to Class A ordinary Shares",
    ],
  ])("drops %s", (_, name) => {
    expect(isCommonEquity(name)).toBe(false);
  });

  it.each([
    ["NVDA", "NVIDIA Corporation Common Stock"],
    ["GOOGL", "Alphabet Inc. Class A Common Stock"],
    ["BRK/B", "Berkshire Hathaway Inc."],
    ["TSM", "Taiwan Semiconductor Manufacturing Company Ltd."],
    [
      "SHEL",
      "Shell PLC American Depositary Shares (each representing two (2) Ordinary Shares) ",
    ],
    [
      "ITUB",
      "Itau Unibanco Banco Holding SA American Depositary Shares (Each repstg 500 Preferred shares)",
    ],
    [
      "AMX",
      "America Movil S.A.B. de C.V. American Depositary Shares (each representing the right to receive twenty (20) Series B Shares",
    ],
    [
      "IRS",
      "IRSA Inversiones Y Representaciones S.A. Global Depositary Shares (Each representing ten shares of Common Stock)",
    ],
    ["MPLX", "MPLX LP Common Units Representing Limited Partner Interests"],
    ["BEP", "Brookfield Renewable Partners L.P. Limited Partnership Units"],
    ["UNH", "UnitedHealth Group Incorporated Common Stock (DE)"],
    ["PFBC", "Preferred Bank Common Stock"],
    ["OBAI", "Our Bond Inc. Common Stock"],
    [
      "PSF",
      "Cohen & Steers Select Preferred and Income Fund Inc. Common Stock",
    ],
    [
      "EIM",
      "Eaton Vance Municipal Bond Fund Common Shares of Beneficial Interest $.01 par value",
    ],
  ])("keeps %s", (_, name) => {
    expect(isCommonEquity(name)).toBe(true);
  });
});
