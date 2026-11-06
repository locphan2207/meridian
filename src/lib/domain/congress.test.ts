import { describe, expect, it } from "vitest";

import {
  AMOUNT_BANDS,
  assetTypeOf,
  bandOf,
  filedAfter,
  isElectronicPtr,
  isLate,
  kindOf,
  NOT_STATED,
  ownerLabel,
  ownerOf,
  tickerOf,
  WINDOWS,
} from "./congress";

describe("amount bands", () => {
  it("are the form’s eleven ranges, in order", () => {
    expect(AMOUNT_BANDS).toHaveLength(11);
    expect(bandOf("$1,001 - $15,000")).toBe(0);
    expect(bandOf("Over $50,000,000")).toBe(9);
    expect(bandOf("Spouse/DC Over $1,000,000")).toBe(10);
  });

  it("match a range wrapped onto two lines, wherever the wrap fell", () => {
    expect(bandOf("$1,000,001 - $5,000,000")).toBe(6);
    expect(bandOf("$1,000,001 -  $5,000,000")).toBe(6);
    expect(bandOf("$1,000,001 - $5,000, 000")).toBe(6);
  });

  it("leave an exact figure, or anything else, without a band", () => {
    expect(bandOf("$823.45")).toBeUndefined();
    expect(bandOf("")).toBeUndefined();
    expect(bandOf("$1,001 - $15,001")).toBeUndefined();
  });
});

describe("owner", () => {
  it('maps the three codes, and a blank to absent — "Not stated", never "Self"', () => {
    expect(ownerOf("SP")).toBe("spouse");
    expect(ownerOf("JT")).toBe("joint");
    expect(ownerOf("DC")).toBe("child");
    expect(ownerOf("")).toBeUndefined();
    expect(ownerOf(undefined)).toBeUndefined();
    expect(ownerOf("XX")).toBeUndefined();
    expect(ownerOf("constructor")).toBeUndefined();
    expect(ownerLabel(undefined)).toBe(NOT_STATED);
    expect(NOT_STATED).toBe("Not stated");
    expect(ownerLabel("spouse")).toBe("Spouse");
  });
});

describe("transaction kind", () => {
  it("reads the four types and nothing else", () => {
    expect(kindOf("P")).toBe("purchase");
    expect(kindOf("S")).toBe("sale");
    expect(kindOf("S (partial)")).toBe("partial-sale");
    expect(kindOf("S ( partial )")).toBe("partial-sale");
    expect(kindOf("E")).toBe("exchange");
    expect(kindOf("X")).toBeUndefined();
    expect(kindOf("")).toBeUndefined();
    expect(kindOf("toString")).toBeUndefined();
  });
});

describe("filed after", () => {
  it("counts days from the trade to the filing, against the 45-day limit", () => {
    expect(filedAfter("2025-01-13", "2025-02-13")).toBe(31);
    expect(isLate("2025-01-13", "2025-02-27")).toBe(false); // 45 days
    expect(isLate("2025-01-13", "2025-02-28")).toBe(true); // 46
    // A filer's error is kept, not corrected: the trade dated after the filing.
    expect(filedAfter("2025-03-02", "2025-03-01")).toBe(-1);
  });

  it("answers nothing for a date that is not one", () => {
    expect(filedAfter("2025-02-30", "2025-03-01")).toBeUndefined();
    expect(isLate("", "2025-03-01")).toBeUndefined();
  });
});

describe("ticker", () => {
  it("reads the filer's own ticker, the last parenthesised one", () => {
    expect(tickerOf("Accenture plc Class A Ordinary Shares (ACN) [ST]")).toBe(
      "ACN",
    );
    expect(
      tickerOf("Berkshire Hathaway Inc. New Common Stock (BRK.B) [OP]"),
    ).toBe("BRK.B");
    expect(tickerOf("Alphabet Inc. (Google) Class C (GOOG) [ST]")).toBe("GOOG");
  });

  it("reads no ticker from a CUSIP, a fund name or a bare name", () => {
    expect(
      tickerOf("US TREASUR NOTE 3.75% DUE 08/15/27 (91282CLG4) [GS]"),
    ).toBeUndefined();
    expect(
      tickerOf("New Water Capital Partners II, LP (GLAS Funds, LP) [HN]"),
    ).toBeUndefined();
    expect(tickerOf("Hologic, Inc. [PS]")).toBeUndefined();
  });

  it("reads the asset-type code", () => {
    expect(assetTypeOf("Intel Corporation - Common Stock (INTC) [OP]")).toBe(
      "OP",
    );
    expect(assetTypeOf("Something with no code")).toBeUndefined();
  });
});

describe("filings", () => {
  it("tells electronic from paper by DocID alone", () => {
    expect(isElectronicPtr("20035727")).toBe(true);
    expect(isElectronicPtr("8221322")).toBe(false);
    expect(isElectronicPtr("9115765")).toBe(false);
    expect(isElectronicPtr("10078673")).toBe(false); // a candidate report's range
    expect(isElectronicPtr("2003572")).toBe(false);
  });

  it("has the three windows the owner chose, and no 1Y", () => {
    expect(WINDOWS).toEqual(["14D", "30D", "90D"]);
  });
});
